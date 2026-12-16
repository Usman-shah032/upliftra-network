import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'

import Alert from '../feedback/Alert'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import ConfirmDialog from '../ui/ConfirmDialog'
import FormSection from '../ui/FormSection'
import { createSequence } from '../../lib/auth/state.ts'
import { useProfile } from '../../lib/profile'
import { PICTURE_INPUT_ACCEPT, PICTURE_SELECTION_MESSAGES, checkPictureDimensions, checkPictureSelection, profilePictureUrl } from '../../lib/profile/picture.ts'
import { PROFILE_PICTURE_LIMITS, type ProfileHead } from '../../lib/profile/types.ts'
import { formatDate } from '../../lib/profile/display.ts'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['picture'] as const

/**
 * The local preview of a chosen file. Its `blob:` URL exists only while
 * this element is mounted for that file: it is created in an effect and put
 * on the element directly (never held in state, so nothing else can keep
 * it), and revoked when the file is replaced, the selection is cancelled or
 * uploaded, the tab changes, the person signs out or the section unmounts.
 */
function PicturePreview({ file }: { file: Blob }) {
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = imageRef.current
    if (image === null) return
    const url = URL.createObjectURL(file)
    image.src = url
    return () => {
      image.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [file])

  return (
    <span className="relative inline-flex h-20 w-20 shrink-0 items-center justify-center overflow-visible rounded-full">
      <img ref={imageRef} alt="Preview of the chosen picture" decoding="async" className="h-full w-full rounded-full border border-line bg-surface object-cover" />
    </span>
  )
}

type Selection = {
  file: File
  width: number
  height: number
}

type ProfilePictureSectionProps = {
  head: ProfileHead
}

/**
 * Reads the chosen file's dimensions by decoding it in the browser. The
 * decode also proves the file is an image this browser understands; the
 * backend decodes it again on its own terms.
 */
async function readDimensions(file: File): Promise<{ width: number; height: number } | undefined> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return size
    } catch {
      return undefined
    }
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(undefined)
    }
    image.src = url
  })
}

/**
 * The profile picture: what is stored now, a file chooser with a local
 * preview, the upload (or replacement) and the removal, each applied only
 * from the backend's answer. The chosen file is checked in the browser
 * first (type, size, dimensions) so most refusals never leave the device;
 * every check of a selection carries a sequence ticket, so the result of
 * an earlier choice can never land on a later one. A selected file that
 * has not been uploaded counts as an unsaved change.
 */
function ProfilePictureSection({ head }: ProfilePictureSectionProps) {
  const { uploadPicture, removePicture } = useProfile()
  const ids = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const selectionSequence = useRef(createSequence())
  const [selection, setSelection] = useState<Selection | null>(null)
  const [checking, setChecking] = useState(false)
  const [selectionError, setSelectionError] = useState<string>()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [saved, setSaved] = useState<'uploaded' | 'removed'>()
  const { saving, error, serverErrors, run, clear } = useSaveAction(SHOWN_FIELDS)

  const currentUrl = profilePictureUrl(head.picture)
  const dirty = selection !== null || checking
  useReportUnsavedChanges('picture', dirty)

  // Whatever is being checked when the section goes away is discarded.
  useEffect(() => {
    const sequence = selectionSequence.current
    return () => {
      sequence.next()
    }
  }, [])

  function resetInput() {
    if (inputRef.current) inputRef.current.value = ''
  }

  function discardSelection() {
    selectionSequence.current.next()
    setSelection(null)
    setChecking(false)
    setSelectionError(undefined)
    resetInput()
  }

  async function handleChoose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    const ticket = selectionSequence.current.next()
    setSelection(null)
    setSelectionError(undefined)
    setSaved(undefined)
    clear()
    if (!file) {
      setChecking(false)
      return
    }
    const rejection = checkPictureSelection(file)
    if (rejection) {
      setChecking(false)
      setSelectionError(PICTURE_SELECTION_MESSAGES[rejection])
      resetInput()
      return
    }
    setChecking(true)
    const size = await readDimensions(file)
    if (!selectionSequence.current.isCurrent(ticket)) return
    setChecking(false)
    if (size === undefined) {
      setSelectionError(PICTURE_SELECTION_MESSAGES.undecodable)
      resetInput()
      return
    }
    const bounds = checkPictureDimensions(size.width, size.height)
    if (bounds) {
      setSelectionError(PICTURE_SELECTION_MESSAGES[bounds])
      resetInput()
      return
    }
    setSelection({ file, ...size })
  }

  async function handleUpload() {
    if (selection === null || saving) return
    const { file } = selection
    const outcome = await run(() => uploadPicture(file))
    if (!outcome.ok) return
    discardSelection()
    setSaved('uploaded')
  }

  async function handleRemove() {
    setConfirmRemove(false)
    if (saving) return
    const outcome = await run(() => removePicture())
    if (!outcome.ok) return
    discardSelection()
    setSaved('removed')
  }

  const fieldError = selectionError ?? serverErrors['picture']
  const hasPicture = head.picture !== null

  return (
    <FormSection
      title="Profile picture"
      description={`A JPEG, PNG or WebP photo up to ${Math.floor(PROFILE_PICTURE_LIMITS.maxUploadBytes / (1024 * 1024))} MB and at least ${PROFILE_PICTURE_LIMITS.minSide} pixels on each side. It is stored as a ${PROFILE_PICTURE_LIMITS.outputSide}-pixel square and shown only to you for now.`}
    >
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex flex-col items-center gap-2">
          {selection !== null ? (
            <PicturePreview file={selection.file} />
          ) : (
            <Avatar key={currentUrl ?? 'none'} src={currentUrl} name={head.displayName} size="xl" alt={hasPicture ? 'Your profile picture' : head.displayName} />
          )}
          <span className="text-caption text-subtle" aria-live="polite">
            {selection !== null ? 'Preview (not uploaded yet)' : hasPicture ? 'Current picture' : 'No picture yet'}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="space-y-2">
            <label htmlFor={`${ids}-file`} className="block text-label text-ink">
              {hasPicture ? 'Choose a new picture' : 'Choose a picture'}
            </label>
            <input
              ref={inputRef}
              id={`${ids}-file`}
              name="picture"
              type="file"
              accept={PICTURE_INPUT_ACCEPT}
              disabled={saving}
              onChange={(event) => void handleChoose(event)}
              aria-describedby={fieldError ? `${ids}-file-error` : `${ids}-file-hint`}
              aria-invalid={fieldError ? true : undefined}
              className="block w-full text-supporting text-ink file:mr-3 file:rounded-full file:border file:border-line file:bg-surface file:px-4 file:py-2 file:text-sm file:font-semibold file:text-navy-900 hover:file:bg-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30 disabled:opacity-60"
            />
            {fieldError ? (
              <p id={`${ids}-file-error`} className="text-supporting text-danger-700" role="alert">
                {fieldError}
              </p>
            ) : (
              <p id={`${ids}-file-hint`} className="text-supporting text-muted">
                {checking
                  ? 'Checking the image…'
                  : selection
                    ? `${selection.file.name} (${selection.width} × ${selection.height} pixels). Upload it to make it your picture, or cancel.`
                    : head.picture
                      ? `Picture last changed ${formatDate(head.picture.updatedAt)}.`
                      : 'Square photos look best. The image is cropped to a square from its centre.'}
              </p>
            )}
          </div>

          {error && <Alert variant="danger">{error}</Alert>}
          {saved === 'uploaded' && !dirty && !error && <Alert variant="success">Your profile picture has been saved.</Alert>}
          {saved === 'removed' && !dirty && !error && <Alert variant="success">Your profile picture has been removed.</Alert>}

          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => void handleUpload()} loading={saving && selection !== null} disabled={selection === null || checking || saving}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {hasPicture ? 'Replace picture' : 'Upload picture'}
            </Button>
            {(selection !== null || checking) && (
              <Button type="button" variant="outline" onClick={discardSelection} disabled={saving}>
                Cancel
              </Button>
            )}
            {hasPicture && selection === null && !checking && (
              <Button type="button" variant="outline" onClick={() => setConfirmRemove(true)} disabled={saving}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Remove picture
              </Button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title="Remove your profile picture?"
        description="Your initials will be shown instead. You can upload a new picture at any time."
        confirmLabel="Remove picture"
        cancelLabel="Keep it"
        variant="danger"
        loading={saving}
        onConfirm={() => void handleRemove()}
        onCancel={() => setConfirmRemove(false)}
      />
    </FormSection>
  )
}

export default ProfilePictureSection

import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'

import IconButton from './IconButton'
import Input from './Input'

type PasswordFieldProps = Omit<ComponentProps<typeof Input>, 'type' | 'endAction' | 'endIcon'>

/**
 * Password input with an accessible show/hide control. Each field keeps its
 * own visibility state, starts hidden, and the toggle is a non-submitting
 * button with a pressed state. The value is never read here.
 */
function PasswordField({ id, ...props }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)

  return (
    <Input
      {...props}
      id={id}
      type={visible ? 'text' : 'password'}
      endAction={
        <IconButton
          type="button"
          variant="ghost"
          size="md"
          label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          aria-controls={id}
          onClick={() => setVisible((value) => !value)}
          icon={
            visible ? (
              <EyeOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Eye className="h-5 w-5" aria-hidden="true" />
            )
          }
        />
      }
    />
  )
}

export default PasswordField

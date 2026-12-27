import { MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'

import Avatar from '../ui/Avatar'
import Badge from '../ui/Badge'
import { memberPictureUrl } from '../../lib/members/api.ts'
import type { MemberSummary } from '../../lib/members/types.ts'
import { SKILL_LEVEL_LABELS } from '../../lib/profile/display.ts'

type MemberCardProps = {
  member: MemberSummary
  /** True when the entry is the signed-in member, so the card says so. */
  isSelf?: boolean
}

/** One directory entry: what the backend sent for this member and a link to their profile, nothing invented. */
function MemberCard({ member, isSelf = false }: MemberCardProps) {
  return (
    <li className="rounded-card border border-line bg-surface p-5 transition-shadow duration-150 hover:shadow-md">
      <div className="flex items-start gap-4">
        <Avatar src={memberPictureUrl(member.accountId, member.picture)} name={member.displayName} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-subheading text-ink">
              <Link
                to={`/portal/members/${encodeURIComponent(member.accountId)}`}
                className="rounded-sm hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
              >
                {member.displayName}
              </Link>
            </h3>
            <Badge variant="success">Approved mentor</Badge>
            {isSelf && <Badge variant="primary">You</Badge>}
          </div>
          <p className="mt-1 text-supporting text-muted">{member.headline ?? 'No headline yet.'}</p>
          {member.location && (
            <p className="mt-2 inline-flex items-center gap-1 text-meta text-subtle">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {member.location}
            </p>
          )}
          {member.skills.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={`Skills of ${member.displayName}`}>
              {member.skills.map((skill) => (
                <li key={`${skill.position}-${skill.skill}`}>
                  <Badge>{skill.level ? `${skill.skill} · ${SKILL_LEVEL_LABELS[skill.level]}` : skill.skill}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </li>
  )
}

export default MemberCard

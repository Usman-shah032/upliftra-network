import type { ReactNode } from 'react'
import { MapPin } from 'lucide-react'

import Avatar from '../ui/Avatar'
import Badge from '../ui/Badge'
import { memberPictureUrl } from '../../lib/members/api.ts'
import type { MemberProfile } from '../../lib/members/types.ts'
import type { AccountRoleName } from '../../lib/auth/types.ts'
import {
  ACHIEVEMENT_KIND_LABELS,
  SKILL_LEVEL_LABELS,
  formatAchievementDate,
  formatDate,
  formatEducationPeriod,
  formatExperiencePeriod,
} from '../../lib/profile/display.ts'

const ROLE_LABELS: Readonly<Record<AccountRoleName, string>> = {
  mentor: 'Approved mentor',
  recruiter: 'Approved recruiter',
}

type MemberProfileViewProps = {
  profile: MemberProfile
  /** True when the profile is the signed-in member's own, so the page says so. */
  isSelf?: boolean
}

function Section({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`${id}-heading`} className="text-subheading text-ink">
          {title}
        </h2>
        <span className="text-meta text-subtle">{count === 0 ? 'None listed' : count === 1 ? '1 entry' : `${count} entries`}</span>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Entry({ title, subtitle, meta, badge, description }: { title: string; subtitle?: string; meta?: string; badge?: ReactNode; description?: string | null }) {
  return (
    <li className="border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-label text-ink">{title}</h3>
        {badge}
      </div>
      {subtitle && <p className="mt-0.5 text-supporting text-ink">{subtitle}</p>}
      {meta && <p className="mt-1 text-meta text-subtle">{meta}</p>}
      {description && <p className="mt-2 whitespace-pre-line text-supporting text-muted">{description}</p>}
    </li>
  )
}

/** A member's profile as the backend shows it to other members: read-only, in the editor's order, with honest empty sections. */
function MemberProfileView({ profile, isSelf = false }: MemberProfileViewProps) {
  const { member } = profile
  const updated = member.updatedAt ? formatDate(member.updatedAt) : ''

  return (
    <div className="space-y-6">
      <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <Avatar src={memberPictureUrl(member.accountId, member.picture)} name={member.displayName} size="xl" />
          <div className="min-w-0 flex-1">
            <h1 id="member-heading" className="text-heading text-navy-900">
              {member.displayName}
            </h1>
            <p className="mt-1 text-body text-muted">{member.headline ?? 'No headline yet.'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {member.roles.map((role) => (
                <Badge key={role} variant="success">
                  {ROLE_LABELS[role]}
                </Badge>
              ))}
              {isSelf && <Badge variant="primary">This is you</Badge>}
              {member.location && (
                <span className="inline-flex items-center gap-1 text-supporting text-muted">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {member.location}
                </span>
              )}
            </div>
          </div>
        </div>
        {member.about ? (
          <p className="mt-5 whitespace-pre-line border-t border-line pt-5 text-supporting text-ink">{member.about}</p>
        ) : (
          <p className="mt-5 border-t border-line pt-5 text-supporting text-muted">This member has not written about themselves yet.</p>
        )}
        {updated && <p className="mt-4 text-caption text-subtle">Profile last updated {updated}.</p>}
      </div>

      <Section id="member-skills" title="Skills" count={profile.skills.length}>
        {profile.skills.length === 0 ? (
          <p className="text-supporting text-muted">No skills listed.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {profile.skills.map((skill) => (
              <li key={`${skill.position}-${skill.skill}`}>
                <Badge>{skill.level ? `${skill.skill} · ${SKILL_LEVEL_LABELS[skill.level]}` : skill.skill}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="member-experience" title="Experience" count={profile.experience.length}>
        {profile.experience.length === 0 ? (
          <p className="text-supporting text-muted">No experience listed.</p>
        ) : (
          <ul className="space-y-4">
            {profile.experience.map((record) => (
              <Entry
                key={record.id}
                title={record.title}
                subtitle={record.location ? `${record.organization} · ${record.location}` : record.organization}
                meta={formatExperiencePeriod(record)}
                badge={record.isCurrent ? <Badge variant="primary">Current</Badge> : undefined}
                description={record.description}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section id="member-education" title="Education" count={profile.education.length}>
        {profile.education.length === 0 ? (
          <p className="text-supporting text-muted">No education listed.</p>
        ) : (
          <ul className="space-y-4">
            {profile.education.map((record) => (
              <Entry
                key={record.id}
                title={record.qualification}
                subtitle={record.fieldOfStudy ? `${record.institution} · ${record.fieldOfStudy}` : record.institution}
                meta={formatEducationPeriod(record)}
                badge={record.isCurrent ? <Badge variant="primary">Current</Badge> : undefined}
                description={record.description}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section id="member-achievements" title="Achievements" count={profile.achievements.length}>
        {profile.achievements.length === 0 ? (
          <p className="text-supporting text-muted">No achievements listed.</p>
        ) : (
          <ul className="space-y-4">
            {profile.achievements.map((record) => (
              <Entry
                key={record.id}
                title={record.title}
                subtitle={record.issuer ?? undefined}
                meta={formatAchievementDate(record) || undefined}
                badge={<Badge>{ACHIEVEMENT_KIND_LABELS[record.kind]}</Badge>}
                description={record.description}
              />
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

export default MemberProfileView

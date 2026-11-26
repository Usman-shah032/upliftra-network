/**
 * Event data shared by the Events page and the landing page.
 *
 * This is a temporary static source. Once the backend exists these records
 * move to the database and this file becomes a fetch helper. Only real,
 * actually-held or scheduled sessions belong here.
 */

export type EventItem = {
  id: string
  title: string
  category: string
  dateTime: string
  durationHours: number
  speaker: string
  speakerRole: string
  speakerImage?: string
  description: string
  topics: string[]
  registrationUrl?: string
}

export type EventStatus = 'Upcoming' | 'Completed'

export const events: EventItem[] = [
  {
    id: 'ai-agents-automation',
    title: 'Building AI Agents & Automation',
    category: 'AI & Automation',
    dateTime: '2026-10-17T17:00:00+05:00',
    durationHours: 2,
    speaker: 'Saba Junaid',
    speakerRole: 'Session Speaker',
    speakerImage: '/images/speakers/saba-junaid.jpg',
    description:
      'A practical session focused on building AI agents, connecting AI tools, and creating automated workflows for study, work, and projects.',
    topics: [
      'Build a simple AI agent',
      'Connect AI tools and automate workflows',
      'Test and improve an automation workflow',
      'Explore practical use cases for study and work',
    ],
    registrationUrl: 'https://forms.gle/nJHfhkTyZQrdAzRv6',
  },
  {
    id: 'cloud-data-pipelines',
    title: 'Building Scalable Cloud & Data Pipelines with AWS',
    category: 'Cloud & Data',
    dateTime: '2026-10-11T17:00:00+05:00',
    durationHours: 2,
    speaker: 'Muhammad Umair Ashraf',
    speakerRole: 'Industry Speaker & Cloud/Data Expert',
    speakerImage: '/images/speakers/umair-ashraf.jpg',
    description:
      'A practical introduction to scalable cloud infrastructure and data pipelines, with a focus on AWS and modern cloud and data engineering tools.',
    topics: [
      'AWS and cloud infrastructure',
      'Data engineering and pipeline concepts',
      'DevOps tools including Docker and Kubernetes',
      'Cloud and data platforms used in industry',
    ],
  },
]

export function getEventStatus(event: EventItem, now: number): EventStatus {
  const endTime =
    new Date(event.dateTime).getTime() + event.durationHours * 60 * 60 * 1000
  return now < endTime ? 'Upcoming' : 'Completed'
}

export function formatEventDate(dateTime: string): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(dateTime))
}

export function formatEventTime(dateTime: string): string {
  return (
    new Intl.DateTimeFormat('en-PK', {
      timeZone: 'Asia/Karachi',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(dateTime)) + ' PKT'
  )
}

/** Latest events first. */
export function sortEventsByDate(list: EventItem[]): EventItem[] {
  return [...list].sort(
    (a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime(),
  )
}

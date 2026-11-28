import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'

import { footerNav, site } from '../../config/site'

const columns = [
  { title: 'Platform', items: footerNav.platform },
  { title: 'Company', items: footerNav.company },
  { title: 'Account', items: footerNav.account },
]

const linkClass =
  'inline-flex min-h-9 items-center text-sm text-white/75 transition-colors duration-150 hover:text-white focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-white/40'

function Footer() {
  return (
    <footer className="bg-navy-900 text-white">
      <div className="container-page py-12 lg:py-16">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-12">
          <div className="max-w-sm">
            <p className="text-subheading text-white">{site.name}</p>
            <p className="mt-1 text-label text-brand-200">{site.tagline}</p>
            <p className="mt-4 text-supporting text-white/70">
              A career development and professional networking platform for
              students, professionals, mentors, companies and universities in{' '}
              {site.region}.
            </p>

            <a
              href={site.links.whatsappCommunity}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-white transition-colors duration-150 hover:text-brand-200 focus-visible:outline-none focus-visible:rounded-sm focus-visible:ring-4 focus-visible:ring-white/40"
            >
              Join the WhatsApp community
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-eyebrow text-white/60">{column.title}</h2>
              <ul className="mt-4 space-y-1">
                {column.items.map((item) => (
                  <li key={item.path}>
                    <Link to={item.path} className={linkClass}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/10 pt-6 text-caption text-white/60 md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {site.name}. All rights reserved.
          </p>
          <nav aria-label="Legal">
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {footerNav.legal.map((item) => (
                <li key={item.path}>
                  <Link to={item.path} className={`${linkClass} text-xs text-white/60`}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  )
}

export default Footer

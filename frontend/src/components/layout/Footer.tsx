import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'

import { footerNav, site } from '../../config/site'

const columns = [
  { title: 'Platform', items: footerNav.platform },
  { title: 'Company', items: footerNav.company },
  { title: 'Account', items: footerNav.account },
]

function Footer() {
  return (
    <footer className="border-t border-line bg-navy-900 text-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="max-w-sm">
            <p className="text-lg font-bold tracking-tight">{site.name}</p>
            <p className="mt-3 text-sm leading-7 text-white/70">
              {site.tagline} A career development and professional
              networking platform for students, professionals, mentors,
              companies and universities in {site.region}.
            </p>

            <a
              href={site.links.whatsappCommunity}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-white/85 transition hover:text-white"
            >
              Join the WhatsApp community
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-3 text-sm text-white/70">
                {column.items.map((item) => (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      className="transition hover:text-white"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/10 pt-6 text-sm text-white/60 md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {site.name}. All rights reserved.
          </p>
          <nav aria-label="Legal">
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {footerNav.legal.map((item) => (
                <li key={item.path}>
                  <Link to={item.path} className="transition hover:text-white">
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

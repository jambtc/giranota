import type { LibraryScore } from './score'
import { t } from './messages'

export const formats = ['pdf', 'mid', 'kar', 'mxl', 'other'] as const
export type Category = typeof formats[number]
export function category(item: LibraryScore): Category {
  const format = item.format
  return format === 'pdf' || format === 'mid' || format === 'kar' || format === 'mxl' ? format : 'other'
}

export function Dashboard({ items, onFilter }: { items: LibraryScore[]; onFilter: (format: Category) => void }) {
  const counts = { pdf: 0, mid: 0, kar: 0, mxl: 0, other: 0 }
  for (const item of items) {
    counts[category(item)]++
  }
  const categories = [
    { type: 'pdf', label: 'PDF', color: '#244b39' },
    { type: 'mid', label: 'MID', color: '#477e92' },
    { type: 'kar', label: 'KAR', color: '#a16b35' },
    { type: 'mxl', label: 'MXL', color: '#a34c67' },
    { type: 'other', label: t('otherMusic'), color: '#856d9d' },
  ] as const
  return (
    <section className="dashboard-overview" aria-label={t('musicOverview')}>
      <div className="dashboard-total"><span>{t('totalMusic')}</span><strong>{items.length}</strong></div>
      <div className="format-stats">
        {categories.map(({ type, label, color }) => (
          <div key={type} role="group" aria-label={label}>
          <button type="button" className="format-stat" aria-label={label} onClick={() => onFilter(type)}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r="18" fill="none" stroke="#e3e7dd" strokeWidth="8" />
              <circle cx="24" cy="24" r="18" fill="none" stroke={color} strokeWidth="8"
                pathLength="100" strokeDasharray={`${items.length ? counts[type] / items.length * 100 : 0} 100`}
                transform="rotate(-90 24 24)" />
            </svg>
            <span><strong>{counts[type]}</strong><span>{label}</span></span>
          </button>
          </div>
        ))}
      </div>
    </section>
  )
}

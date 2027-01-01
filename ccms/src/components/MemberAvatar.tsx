import { useState, useEffect } from 'react'

// The theme holds the eight colour pairs, for light and dark.
const PALETTE = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ bg: `var(--avatar-${n}-bg)`, color: `var(--avatar-${n}-fg)` }))

function avatarPalette(first: string, last: string) {
  const s = (first + last).toLowerCase()
  let h = 0
  for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h)
  return PALETTE[Math.abs(h) % PALETTE.length]
}

interface Props {
  firstName: string
  lastName: string
  photoUrl?: string | null
  size?: number
  className?: string
}

export function MemberAvatar({ firstName, lastName, photoUrl, size = 40, className }: Props) {
  const [imgFailed, setImgFailed] = useState(false)
  useEffect(() => { setImgFailed(false) }, [photoUrl])

  const showPhoto = !!photoUrl && !imgFailed
  const { bg, color } = avatarPalette(firstName, lastName)
  const fontSize = Math.max(Math.round(size * 0.35), 10)

  return (
    <div
      className={className}
      style={{
        width: size, height: size, borderRadius: '50%',
        flexShrink: 0, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: showPhoto ? 'transparent' : bg,
        color, fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
        fontWeight: 600, fontSize,
      }}
    >
      {showPhoto ? (
        <img
          src={photoUrl!}
          alt={`${firstName} ${lastName}`}
          loading="lazy"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => setImgFailed(true)}
        />
      ) : `${firstName[0] ?? ''}${lastName[0] ?? ''}`.toUpperCase()}
    </div>
  )
}

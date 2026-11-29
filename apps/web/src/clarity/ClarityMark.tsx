import { useId } from 'react';

/** The Clarity product mark: a faceted prism in the spectrum colours. */
export function ClarityMark() {
  const gradient = useId();
  return (
    <svg className="clarity-mark" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0%" y1="5%" x2="100%" y2="95%">
          <stop offset="0" stopColor="#7c5cff" />
          <stop offset="0.55" stopColor="#e851ae" />
          <stop offset="1" stopColor="#f2b035" />
        </linearGradient>
      </defs>
      <path d="M16 3 29 27H3Z" fill={`url(#${gradient})`} />
      <path d="M16 3 20 27H3Z" fill="#fff" fillOpacity="0.27" />
      <path d="M16 3 11 27H3Z" fill="#15233b" fillOpacity="0.19" />
    </svg>
  );
}

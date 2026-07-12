function encodeSvg(svg: string) {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function createArtworkDataUrl(
  title: string,
  subtitle: string,
  colors: [string, string, string],
) {
  const [primary, secondary, accent] = colors;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${primary}" />
          <stop offset="100%" stop-color="${secondary}" />
        </linearGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#bg)" rx="48" />
      <rect x="80" y="120" width="1040" height="560" rx="36" fill="rgba(255,255,255,0.12)" />
      <g transform="translate(600 380)">
        <rect x="-220" y="-120" width="440" height="200" rx="18" fill="${accent}" opacity="0.92" />
        <rect x="-260" y="-30" width="70" height="240" rx="18" fill="#2f3438" />
        <rect x="190" y="-30" width="70" height="240" rx="18" fill="#2f3438" />
        <rect x="-60" y="80" width="120" height="120" rx="20" fill="#f1e7d1" opacity="0.9" />
      </g>
      <text x="96" y="132" fill="#f7f2e8" font-size="32" font-family="Verdana, sans-serif">${title}</text>
      <text x="96" y="176" fill="#f7f2e8" font-size="18" font-family="Verdana, sans-serif" opacity="0.8">${subtitle}</text>
      <circle cx="1030" cy="180" r="54" fill="rgba(255,255,255,0.16)" />
      <circle cx="1090" cy="250" r="18" fill="rgba(255,255,255,0.28)" />
    </svg>
  `;

  return encodeSvg(svg);
}

export function createItemThumbDataUrl(label: string, color: string) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220">
      <rect width="320" height="220" rx="24" fill="${color}" />
      <rect x="52" y="58" width="216" height="104" rx="20" fill="rgba(255,255,255,0.22)" />
      <text x="160" y="192" text-anchor="middle" fill="#fff8ea" font-size="20" font-family="Verdana, sans-serif">${label}</text>
    </svg>
  `;

  return encodeSvg(svg);
}

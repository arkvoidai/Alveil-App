export const SITE = {
  name: 'ALVEIL',
  tagline: 'Privacy-first Business Data Operations Workbench',
  domain: 'alveil.arkvoid.com',
  url: 'https://alveil.arkvoid.com',
  email: 'heyarkvoid@gmail.com',
  developer: 'Manish Talukdar',
  publisher: 'Arkvoid',
  year: 2026,
  navLinks: [
    { label: 'Formats', to: '/formats' },
    { label: 'Security', to: '/security' },
    { label: 'Help', to: '/help' },
    { label: 'Changelog', to: '/changelog' },
  ],
  footerColumns: [
    {
      heading: 'Product',
      links: [
        { label: 'Workbench', to: '/app' },
        { label: 'Supported Formats', to: '/formats' },
        { label: 'Limitations', to: '/limitations' },
        { label: 'Changelog', to: '/changelog' },
      ],
    },
    {
      heading: 'Trust & Legal',
      links: [
        { label: 'Security Architecture', to: '/security' },
        { label: 'Privacy Policy', to: '/privacy' },
        { label: 'Terms of Use', to: '/terms' },
      ],
    },
    {
      heading: 'Support',
      links: [
        { label: 'Documentation & Help', to: '/help' },
        { label: 'Sign In', to: '/sign-in' },
      ],
    },
  ],
} as const;

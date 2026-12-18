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
    { label: 'Pricing', to: '/pricing' },
    { label: 'Formats', to: '/formats' },
    { label: 'Security', to: '/security' },
    { label: 'Help', to: '/help' },
  ],
  footerColumns: [
    {
      heading: 'Product',
      links: [
        { label: 'Workbench', to: '/app' },
        { label: 'Pricing', to: '/pricing' },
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
        { label: 'Data Processing (DPA)', to: '/dpa' },
        { label: 'Subprocessors', to: '/subprocessors' },
        { label: 'Refund Policy', to: '/refunds' },
      ],
    },
    {
      heading: 'Support',
      links: [
        { label: 'Support Centre', to: '/support' },
        { label: 'Documentation & Help', to: '/help' },
        { label: 'Sign In', to: '/sign-in' },
      ],
    },
  ],
} as const;

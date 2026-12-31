import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n.js');

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  basePath: '/projects/prodataviz',
  trailingSlash: true,
  async redirects() {
    return [
      {
        source: '/',
        destination: '/fr/',
        permanent: false,
      },
      // The API only receives /api/*: its first addresses lead to the ones it has there.
      { source: '/:page(docs|redoc)', destination: '/api/docs', permanent: false },
      { source: '/openapi.json', destination: '/api/openapi.json', permanent: false },
    ];
  },
};

export default withNextIntl(nextConfig);

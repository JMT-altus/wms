import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  // Server actions accept 1 MB by default, which rejected every attachment and policy PDF sent through one. The
  // files themselves are limited to 25 MB where they are saved. (Vercel also caps a request at about 4.5 MB.)
  experimental: { serverActions: { bodySizeLimit: "26mb" } },
  devIndicators: false,
  // The letter PDF preview reads the logo from disk.
  outputFileTracingIncludes: { "/hr/letters/preview": ["./public/logo.png"] },
  serverExternalPackages: ["firebase-admin", "pdfkit"],
  // `next build` uses Turbopack, which refuses a webpack() hook unless it has a setting of its own.
  turbopack: {},
  // Sentry's OpenTelemetry instrumentation loads modules by a computed name, which webpack (`next dev --webpack`)
  // warns about on every compile. Harmless; only that warning, from those packages, is hidden.
  webpack(config) {
    config.ignoreWarnings = [
      ...(config.ignoreWarnings ?? []),
      { module: /@opentelemetry[\\/+]instrumentation/, message: /Critical dependency/ },
    ];
    return config;
  },
  async redirects() {
    return [
      // Collection moved out of Forms into its own module. Old links, bookmarks
      // and notification deep-links keep working; the Collection layout then
      // applies the module's own access check.
      { source: "/forms/collection", destination: "/collection/dashboard", permanent: false },
      { source: "/forms/collection/:path*", destination: "/collection/:path*", permanent: false },
      // Customer Master and Tally Data Import moved from Admin & Master Setup into
      // Forms. Bookmarks and old links land on the new sections, where the Forms
      // layout applies the module's access check (and the pages their own).
      { source: "/master-setup/customers", destination: "/forms/customer-master", permanent: false },
      { source: "/master-setup/tally-import", destination: "/forms/tally-import", permanent: false },
      { source: "/master-setup/tally-import/:path*", destination: "/forms/tally-import/:path*", permanent: false },
    ];
  },
};

export default nextConfig;

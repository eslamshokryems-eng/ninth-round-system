import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001";

// /shop and its product pages are deliberately absent: the catalogue is
// still sample data, so it is hidden from navigation and marked noindex
// until real products exist. The routes themselves still resolve, so no
// existing link breaks. Re-add "/shop" and the product loop below to
// bring it back.
const ROUTES = ["", "/about", "/programs", "/coaches", "/classes", "/trial", "/contact"];

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ROUTES.map((route) => ({
    url: `${SITE_URL}${route}`,
    lastModified: new Date(),
    changeFrequency: "monthly" as const,
    priority: route === "" ? 1 : 0.7,
  }));

  return pages;
}

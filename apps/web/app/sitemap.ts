import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/privacy", "/security"].map((path) => ({
    url: `https://cletusai.vercel.app${path || "/"}`,
  }));
}

import type { NextConfig } from "next";

// Desktop uses its own production output; the website retains its custom server.
const desktopBuild = process.env.DESKTOP_BUILD === "1";
const nextConfig: NextConfig = desktopBuild ? {
  output: "standalone",
  distDir: ".next-desktop",
  outputFileTracingRoot: process.cwd(),
} : {};

export default nextConfig;

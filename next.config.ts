import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Baileys dynamically imports optional media libs (jimp) that aren't
  // installed — fine at runtime (we only send text, and it's wrapped in a
  // catch), but Turbopack's bundler tries to resolve them statically and
  // fails the build. Bundling it as a native require() sidesteps that.
  serverExternalPackages: ["@whiskeysockets/baileys"],
};

export default nextConfig;

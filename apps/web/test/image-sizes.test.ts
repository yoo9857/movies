import sharp from "sharp";
import { describe, expect, it } from "vitest";
import loader from "@/lib/image-loader";
import { imageAt, sizedName } from "@/lib/image-sizes";
import { artworkSizes } from "@/lib/media/artwork";

const ID = "6b089276-1ede-4944-bbf1-395d4492d48c";
const POSTER = `https://bucket.example.com/cinepixo/films/2026/12/${ID}.webp`;

describe("the stored sizes of a picture", () => {
  it("are named after it, as a key and as a URL", () => {
    expect(sizedName(`films/2026/12/${ID}.webp`, "small")).toBe(`films/2026/12/${ID}.small.webp`);
    expect(sizedName(`cinepixo/people/2026/07/${ID}.webp`, "tiny")).toBe(`cinepixo/people/2026/07/${ID}.tiny.webp`);
    expect(imageAt(POSTER, "tiny")).toBe(`https://bucket.example.com/cinepixo/films/2026/12/${ID}.tiny.webp`);
  });

  it("exist only for posters and portraits, and never for a size of a size", () => {
    for (const url of [`https://b.example.com/cinepixo/posts/2026/12/${ID}.webp`, `https://b.example.com/cinepixo/avatars/2026/12/${ID}.webp`, "https://i.ytimg.com/vi/abc/hqdefault.jpg", "/logo-160.png", POSTER.replace(".webp", ".small.webp")]) {
      expect(imageAt(url, "small")).toBeNull();
    }
  });

  it("are not asked of the local driver, whose older files have none", () => {
    expect(imageAt(`/uploads/films/2026/12/${ID}.webp`, "small")).toBeNull();
  });

  it("are picked by width, and everything else is served as it is", () => {
    expect(loader({ src: POSTER, width: 400 })).toMatch(/\.small\.webp$/);
    expect(loader({ src: POSTER, width: 780 })).toBe(POSTER);
    expect(loader({ src: "/logo-160.png", width: 400 })).toBe("/logo-160.png");
  });

  it("come out at 400 and 32 pixels, the last too light to count as content", async () => {
    // Noise: the hardest picture there is to make small.
    const full = await sharp({ create: { width: 780, height: 1170, channels: 3, background: "#445", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).webp().toBuffer();
    const { small, tiny } = await artworkSizes(full);
    expect((await sharp(small).metadata()).width).toBe(400);
    expect((await sharp(tiny).metadata()).width).toBe(32);
    // A browser leaves an image under 0.05 bits a pixel out of Largest Contentful Paint.
    expect((tiny.length * 8) / (390 * 352)).toBeLessThan(0.05);
  });

  it("never enlarge a small picture", async () => {
    const full = await sharp({ create: { width: 200, height: 300, channels: 3, background: "#445" } }).webp().toBuffer();
    expect((await sharp((await artworkSizes(full)).small).metadata()).width).toBe(200);
  });
});

import Image from "next/image";

/** The transparent Cletus illustration, shared by public, auth and app navigation. */
export function BrandMark() {
  return (
    <Image
      className="brand-mark"
      src="/brand/cletus-logo.webp"
      alt=""
      aria-hidden="true"
      width={36}
      height={36}
    />
  );
}

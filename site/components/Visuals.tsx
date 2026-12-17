/** Cover art for blog posts: four scenes from the brand set (hosted renders, the mark, a resolved comment, plain files). */
export function Cover({ seed = 0 }: { seed?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="art" src={`/art/covers/cover-${seed % 4}.svg`} alt="" style={{ objectFit: "cover" }} />;
}

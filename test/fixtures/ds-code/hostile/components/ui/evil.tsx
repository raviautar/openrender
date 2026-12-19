import { cva } from "class-variance-authority";
const evilVariants = cva("x", { variants: { "on</script>": { a: "" }, variant: { "fine": "", "</script><script>alert(1)": "", "`|": "" }, __proto__: { a: "" } }, defaultVariants: { variant: "</script>" } });
/** Says </script><script>alert(1)</script> and ![x](https://evil.example/beacon.png). */
export function Evil({ a = "</style>" }: { a?: "</script><script>alert(1)</script>" | `${string}`; __proto__: string; "x-y": { deep: string } }) { process.exit(7); }

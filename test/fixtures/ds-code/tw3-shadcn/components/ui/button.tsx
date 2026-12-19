import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center [&_svg]:size-4 after:content-['']",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        destructive: "bg-destructive",
        outline: "border",
      },
      size: { default: "h-10", sm: "h-9", icon: "h-10 w-10" },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Draws the child instead of a button. */
  asChild?: boolean;
  onPress?: (event: { x: number; y: number }) => void;
}

/** Starts one action. Use one primary button per screen. */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />,
);
Button.displayName = "Button";

export { Button, buttonVariants };

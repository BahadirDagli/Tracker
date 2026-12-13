import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-xl font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        outline: "border border-line bg-surface text-muted hover:border-forest hover:text-forest",
        done: "bg-forest text-forest-contrast hover:bg-forest/90",
        primary: "bg-forest text-forest-contrast hover:bg-forest/90",
        ghost: "text-muted hover:bg-surface-2 hover:text-ink",
      },
      size: {
        default: "h-10 px-4 text-sm",
        icon: "size-10",
        sm: "h-8 px-3 text-xs",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
);

type ButtonProps = ComponentProps<typeof BaseButton> & VariantProps<typeof buttonVariants>;

function Button({ className, variant, size, ...props }: ButtonProps) {
  return <BaseButton className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };

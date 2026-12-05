import Link from "next/link";
import { ChevronRight } from "lucide-react";

// A big way home for the inner pages (sort, fixed, stats): full width, 52px,
// easy for a thumb. In RTL "back" points right.
export function BackHome() {
  return (
    <Link href="/" className="xp-backhome">
      <ChevronRight size={22} aria-hidden="true" />
      חזרה למסך הבית
    </Link>
  );
}

import { redirect } from "next/navigation";

// Until the app shell exists (T3), the home page shows the design tokens.
export default function Home() {
  redirect("/design");
}

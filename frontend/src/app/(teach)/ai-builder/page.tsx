import { redirect } from "next/navigation";

// The AI course builder is started from Create course on My courses, so there is no page of its own.
export default function AiBuilderPage() {
  redirect("/courses");
}

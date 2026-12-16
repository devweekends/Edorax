import { redirect } from "next/navigation";

// Organization pages live outside the learn/teach surface split so platform mentors can
// open organizations and drill back into /learners, /review, or course curriculum
// without losing their teach surface cookie.
export async function GET() {
  redirect("/organizations");
}

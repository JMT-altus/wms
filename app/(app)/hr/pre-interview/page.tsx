import { redirect } from "next/navigation";
import { preInterviewHref } from "@/lib/hr/pre-interview";

export default function Page() {
  redirect(preInterviewHref("interview-form") as never);
}

import { redirect } from "next/navigation";
import type { Route } from "next";
import { POST_INTERVIEW_SECTIONS, postInterviewHref } from "@/lib/hr/post-interview";

export default function PostInterviewIndex() {
  redirect(postInterviewHref(POST_INTERVIEW_SECTIONS[0].slug) as Route);
}

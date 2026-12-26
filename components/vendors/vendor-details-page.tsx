"use client";

import * as React from "react";
import type { VendorDetail } from "@/lib/queries/vendor-master";
import { VendorDetailsPanel } from "./vendor-details";

/** One vendor's details as a page (its own address), with the same panel the Details dialog shows. */
export function VendorDetailsPage({ initial, readOnly }: { initial: VendorDetail; readOnly: boolean }) {
  const [detail, setDetail] = React.useState(initial);
  return <VendorDetailsPanel detail={detail} readOnly={readOnly} onDetail={setDetail} />;
}

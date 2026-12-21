"use client";

import { useEndpoint } from "@/lib/api/endpoint";
import type { Resource } from "@/lib/api/resource";
import {
  bookCallLogEndpoint,
  type BookCall,
} from "@/features/command-center/api/command-center.api";

const NONE: BookCall[] = [];

/** Every logged call across the book — the Call Log card and `/command-center/call-log`. */
export function useBookCallLog(): Resource<BookCall[]> {
  return useEndpoint(bookCallLogEndpoint, [], { fallback: NONE });
}

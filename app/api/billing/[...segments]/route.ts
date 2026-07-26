import type { NextRequest } from "next/server";
import {
  billingRouteError,
  handleBillingGet,
  handleBillingPatch,
  handleBillingPost,
} from "@/lib/billing/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ segments: string[] }> };

async function routePath(context: RouteContext): Promise<string> {
  return (await context.params).segments.join("/");
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    return await handleBillingGet(request, await routePath(context));
  } catch (error) {
    return billingRouteError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    return await handleBillingPost(request, await routePath(context));
  } catch (error) {
    return billingRouteError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    return await handleBillingPatch(request, await routePath(context));
  } catch (error) {
    return billingRouteError(error);
  }
}

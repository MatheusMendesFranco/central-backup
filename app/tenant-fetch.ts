"use client";

const ORGANIZATION_KEY = "central:organizationId";

export function selectedOrganizationId() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(ORGANIZATION_KEY)?.trim() || "";
}

export function selectOrganization(organizationId: string) {
  if (typeof window === "undefined") return;
  if (organizationId) window.localStorage.setItem(ORGANIZATION_KEY, organizationId);
  else window.localStorage.removeItem(ORGANIZATION_KEY);
}

export function tenantFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const organizationId = selectedOrganizationId();
  if (organizationId && !headers.has("x-central-organization-id")) headers.set("x-central-organization-id", organizationId);
  return fetch(input, { ...init, headers });
}

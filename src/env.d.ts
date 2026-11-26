/// <reference path="../.astro/types.d.ts" />

interface Window {
  oaiq: ((...args: unknown[]) => void) & { q?: unknown[][] };
}

declare namespace App {
  interface Locals {
    adminUser?: import('@/types/admin').AdminUser;
  }
}
/**
 * White-label theming: the backend's BRAND_* settings (GET /api/public-config)
 * drive the accent ramp, product name and logo, so each client deployment can
 * carry its own brand without a rebuild.
 */
import { useEffect, useState } from 'react';
import { getPublicConfig } from '../services/api';

export interface Brand {
  name: string;
  logo_url: string;
  accent: string;
  support_email: string;
}

export const DEFAULT_BRAND: Brand = { name: 'Agent BI', logo_url: '', accent: '#4f46e5', support_email: '' };

const STEPS: [number, number][] = [
  // [step, mix] — negative mixes toward white, positive toward black, 600 = base
  [50, -0.93], [100, -0.86], [200, -0.72], [300, -0.52], [400, -0.3], [500, -0.12],
  [600, 0], [700, 0.16], [800, 0.32], [900, 0.45], [950, 0.62],
];

const parseHex = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function applyAccent(hex: string) {
  const rgb = parseHex(hex);
  if (!rgb) return;
  const root = document.documentElement;
  for (const [step, mix] of STEPS) {
    const target = mix < 0 ? 255 : 0;
    const t = Math.abs(mix);
    const [r, g, b] = rgb.map((c) => Math.round(c + (target - c) * t));
    root.style.setProperty(`--accent-${step}`, `${r} ${g} ${b}`);
  }
}

let cached: Promise<Brand> | null = null;

export function loadBrand(): Promise<Brand> {
  if (!cached) {
    cached = getPublicConfig()
      .then((cfg) => ({ ...DEFAULT_BRAND, ...(cfg?.brand || {}) }))
      .catch(() => DEFAULT_BRAND)
      .then((brand) => {
        applyAccent(brand.accent);
        if (!window.location.pathname.startsWith('/embed/')) document.title = brand.name;
        return brand;
      });
  }
  return cached;
}

export function useBrand(): Brand {
  const [brand, setBrand] = useState<Brand>(DEFAULT_BRAND);
  useEffect(() => {
    let alive = true;
    loadBrand().then((b) => alive && setBrand(b));
    return () => {
      alive = false;
    };
  }, []);
  return brand;
}

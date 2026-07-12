/// <reference types="vite/client" />

// Provides ambient module declarations for side-effect asset imports (CSS, etc.).
// TS 6.0 checks side-effect imports of non-code modules (TS2882), so this must
// resolve; Vite substitutes the real asset at build time.

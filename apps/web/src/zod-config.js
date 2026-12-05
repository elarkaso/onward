import { z } from 'zod';

// TS1: CSP bez 'unsafe-eval'. Zod 4 jinak při vytváření schémat (import `@onward/domain`)
// zkouší `new Function` a CSP to hlásí jako porušení. Bez JIT validuje stejně, jen pomaleji,
// což u pár formulářů a příkazů nevadí. Musí běžet před prvním importem domény (main.jsx).
z.config({ jitless: true });

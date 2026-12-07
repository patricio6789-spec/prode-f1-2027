# PRODE F1 2027

Pronósticos de F1 entre seis amigos. Web estática en GitHub Pages + Supabase (Postgres, login con Google, permisos por fila).

## Estructura

| Carpeta | Qué hay |
|---|---|
| `web/` | App React (Vite). Motor de puntos en `web/src/lib/scoring.js` con sus pruebas. |
| `supabase/migrations/` | Esquema, lógica y permisos (RLS). `0003_seed_ejemplo.sql` carga jugadores y días de test con **horarios de ejemplo**. |
| `supabase/tests/run.mjs` | Pruebas de la base con Postgres embebido, simulando jugadores. |

## Reglas que garantiza la base

- Toda escritura pasa por funciones (`confirm_test_answer`, `publish_test_day`…); ninguna tabla acepta escrituras directas.
- Antes del cierre cada jugador ve solo sus votos, también Pato. La regla vive en la base (`can_view`).
- Confirmar con la misma clave devuelve el mismo recibo; publicar dos veces no duplica puntos.
- Recordatorios: la base arma la cola (2 h antes del cierre; entre 22:00 y 07:59 se adelanta a las 21:00) y Pato los manda desde el panel con enlaces `wa.me`.

## Comandos

```bash
npm ci && npm run test:db          # pruebas de la base
cd web && npm ci && npm test       # pruebas del motor
cd web && npm run dev              # desarrollo local (necesita .env.local con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY)
```

## Publicación

Cada push a `main` corre las pruebas y publica en Pages. La URL y la clave pública de Supabase van como **variables** del repositorio (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`); la clave pública no es secreta, la seguridad la da RLS. Nunca subir la `service_role` ni la contraseña de la base.

# Coding Standards

## Style

- Use camelCase for variables and functions
- Use PascalCase for components and types
- Prefer named exports over default exports

## Testing

- Every public utility function must have at least one test
- Use descriptive test names that explain the expected behavior

## Architecture

- Keep modules focused on a single responsibility
- Prefer composition over inheritance

## Supabase

- Optional fields in `.update()` and `.insert()` payloads must use `?? null`, **never** `?? undefined`.
  JSON.stringify silently drops `undefined` keys, leaving the existing DB value untouched instead of clearing it.
  Example: `vehicle_id: vehicleId ?? null` — not `vehicleId ?? undefined`.

## UI / z-index

- Lightbox and overlay elements must use `z-[200]` or higher.
  Headless UI Dialog defaults to `z-50`, so any overlay at the same z-level renders behind open forms.

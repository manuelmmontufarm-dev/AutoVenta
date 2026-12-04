/*
 * Tiene que ser el PRIMER import de `main.tsx`: `store.ts` empieza a pedir
 * datos apenas se importa, y para entonces el panel ya tiene que saber qué
 * marca se está mirando (ver `data/marca.ts`).
 */
import { instalarPuente } from "./data/marca";

instalarPuente();

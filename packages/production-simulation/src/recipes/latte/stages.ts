import { recipeStages } from "../recipe-playback.ts";

/**
 * The stages of one latte (Refactor 18, step 16B; F41). The playback model
 * and the scenario compiler read this one table. Before it, the compiler gave
 * the pitcher grasp 1 s and the steam stretch 10 s, and the model 2.6 s and
 * 7.8 s.
 */
export const LATTE_STAGES = recipeStages([
  ["place-cup", 2.4],
  ["espresso-shot", 16],
  ["transfer-cup", 2.2],
  ["grasp-pitcher", 2.6],
  ["steam-stretch", 7.8],
  ["steam-whirlpool", 10],
  ["pour-latte", 12],
  ["return-pitcher", 3],
]);

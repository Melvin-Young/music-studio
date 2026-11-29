/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as generation from "../generation.js";
import type * as jobs from "../jobs.js";
import type * as lyrics from "../lyrics.js";
import type * as mix from "../mix.js";
import type * as model from "../model.js";
import type * as projects from "../projects.js";
import type * as sing from "../sing.js";
import type * as singWriter from "../singWriter.js";
import type * as sources from "../sources.js";
import type * as sourcesProvider from "../sourcesProvider.js";
import type * as sourcesWork from "../sourcesWork.js";
import type * as sourcesWorkSchema from "../sourcesWorkSchema.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  generation: typeof generation;
  jobs: typeof jobs;
  lyrics: typeof lyrics;
  mix: typeof mix;
  model: typeof model;
  projects: typeof projects;
  sing: typeof sing;
  singWriter: typeof singWriter;
  sources: typeof sources;
  sourcesProvider: typeof sourcesProvider;
  sourcesWork: typeof sourcesWork;
  sourcesWorkSchema: typeof sourcesWorkSchema;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

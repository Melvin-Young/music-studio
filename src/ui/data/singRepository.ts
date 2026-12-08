import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { ProjectId } from "../../domain/ids";

export type SingStatus = FunctionReturnType<typeof api.sing.status>;
export interface SingRepository {
  watchSing(
    projectId: ProjectId,
    listener: (value: SingStatus) => void,
    onError: (error: Error) => void,
  ): () => void;
  proposeLyrics(input: FunctionArgs<typeof api.sing.propose>): Promise<unknown>;
  acceptLyrics(input: FunctionArgs<typeof api.sing.accept>): Promise<unknown>;
}

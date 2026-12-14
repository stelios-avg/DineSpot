/** An error whose message is safe to show to the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Database functions raise user-facing messages with the default P0001 code. */
export function dbError(error: { code?: string; message: string }): ApiError {
  if (error.code === "P0001") return new ApiError(error.message);
  if (error.code === "42501") return new ApiError("Not found.", 404);
  console.error("Database error", error);
  return new ApiError("Something went wrong. Please try again.", 500);
}

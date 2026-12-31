import { createClerkAuthenticator } from "./_auth.js";
import { createPlannerHandler } from "./_planner-handler.js";
import { createWeeklyRepository } from "./_planner-repository.js";
import { parseWeekly, serializeWeekly } from "../shared/weekly-contract.js";

export function createWeeklyHandler({
  authenticate = createClerkAuthenticator(),
  repository = createWeeklyRepository(),
} = {}) {
  return createPlannerHandler({
    authenticate,
    repository,
    parse: parseWeekly,
    serialize: serializeWeekly,
    weekly: true,
  });
}

export default { fetch: createWeeklyHandler() };

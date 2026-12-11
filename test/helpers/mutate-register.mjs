// Passed with --import to a child run of a test file: the source named in BONZAI_MUTATION is loaded with its
// replacements applied (mutate-load.mjs). A test is held to catching a defect without the defect being written to src.
import { register } from "node:module";
register("./mutate-load.mjs", import.meta.url);

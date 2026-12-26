/** `JobObjectExtendedLimitInformation`, and the size of its structure in 64 bits. */
const EXTENDED_LIMITS = 9;
const EXTENDED_LIMITS_BYTES = 144;
const FLAGS_AT = 16;
const KILL_ON_JOB_CLOSE = 0x2000;

interface Ffi {
  dlopen(path: string, definitions: Record<string, { arguments: string[]; return: string }>): {
    functions: Record<string, (...values: (bigint | number | Buffer | null)[]) => bigint | number>;
  };
}

/**
 * Puts this process in a Job Object of Windows that ends with it. Everything it
 * starts from then on, and what that starts, is born inside and cannot leave;
 * the only handle is of this process. However it dies, the system closes the
 * handle and ends the whole tree: nothing has to be looked for.
 *
 * False when this Node.js cannot call Windows (before 26.1). The one of the
 * package can. The rest of the failures are errors.
 */
export function endWithThisProcess(): boolean {
  const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi | undefined;
  if (!ffi) return false;

  const { functions } = ffi.dlopen("kernel32.dll", {
    CreateJobObjectW: { arguments: ["pointer", "pointer"], return: "pointer" },
    SetInformationJobObject: { arguments: ["pointer", "int32", "buffer", "uint32"], return: "int32" },
    GetCurrentProcess: { arguments: [], return: "pointer" },
    AssignProcessToJobObject: { arguments: ["pointer", "pointer"], return: "int32" },
  });
  const call = (name: string, ...values: (bigint | number | Buffer | null)[]) => {
    const answer = functions[name]?.(...values);
    if (!answer) throw new Error(`Windows did not accept ${name}: the tests could stay running without the engine.`);
    return answer as bigint;
  };

  const limits = Buffer.alloc(EXTENDED_LIMITS_BYTES);
  limits.writeUInt32LE(KILL_ON_JOB_CLOSE, FLAGS_AT);
  // Without a name and not inherited: no other process can hold it open.
  const job = call("CreateJobObjectW", null, null);
  call("SetInformationJobObject", job, EXTENDED_LIMITS, limits, limits.length);
  call("AssignProcessToJobObject", job, call("GetCurrentProcess"));
  return true;
}

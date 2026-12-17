const maxTimerDelay = 2_147_483_647;

export function createRegistrationDeadline(endsAt: number | null) {
  const deadline = endsAt === null ? null : endsAt * 1000;
  const getSnapshot = () => deadline !== null && Date.now() < deadline;

  function subscribe(notify: () => void) {
    if (deadline === null || deadline <= Date.now()) {
      return () => {};
    }

    let timer: ReturnType<typeof setTimeout>;
    function schedule(target: number) {
      const delay = Math.min(maxTimerDelay, Math.max(0, target - Date.now()));
      timer = setTimeout(() => {
        if (Date.now() < target) {
          schedule(target);
        } else {
          notify();
        }
      }, delay);
    }

    schedule(deadline);
    return () => clearTimeout(timer);
  }

  return { getSnapshot, subscribe };
}

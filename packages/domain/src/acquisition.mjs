// Acquisition policy is independent of scoring, draft format and playoff seeding.
export function defaultWaivers() {
  return {mode:'fab', budget:100, minimum:0, days:1, hour:3, continuous:false, limit:0, clearDay:3};
}

function checkPolicy(ok, message) {
  if (!ok) throw Object.assign(new Error(message), {public:true});
}

export function normalizeWaivers(input) {
  const defaults = defaultWaivers();
  checkPolicy(input && typeof input==='object' && !Array.isArray(input) &&
    [null, Object.prototype].includes(Object.getPrototypeOf(input)) &&
    Reflect.ownKeys(input).every(k => Object.hasOwn(defaults,k)), 'Check the waiver settings.');
  const rules = {...defaults,...input};
  const whole = (n, min, max) => Number.isInteger(n) && n>=min && n<=max;
  checkPolicy(['fab','rolling','free','off'].includes(rules.mode), 'Choose a pickup system.');
  checkPolicy(whole(rules.budget,1,10000), 'Choose a whole FAB budget from 1 to 10,000.');
  checkPolicy(whole(rules.minimum,0,rules.budget), 'Minimum bid must be between zero and the budget.');
  checkPolicy(whole(rules.days,0,7), 'Hold dropped players for 0 to 7 days.');
  checkPolicy(whole(rules.hour,0,23), 'Choose a waiver processing hour.');
  checkPolicy([2,3,4].includes(rules.clearDay), 'Choose Tuesday, Wednesday or Thursday for game waivers.');
  checkPolicy(typeof rules.continuous==='boolean', 'Choose free agency or continuous waivers.');
  checkPolicy(whole(rules.limit,0,100), 'Use 0 to 100 for weekly pickups. Zero means unlimited.');
  return rules;
}

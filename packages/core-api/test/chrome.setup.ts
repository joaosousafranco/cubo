import { ChromeLocations } from '../src/adapters/chrome-locations/ChromeLocations';

// The real-Chrome suites skip where there is no Chrome. In CI that would pass with no test run,
// so a missing Chrome there fails the run instead.
if (process.env.CI && !new ChromeLocations().find()) {
  throw new Error('CI runs the real-Chrome tests, but no Chrome was found on this machine');
}

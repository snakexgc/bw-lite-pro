import { matchVaultSearch } from './search.js';

self.onmessage = ({ data: { values, query, modes } }) => {
  try {
    self.postMessage({ indices: matchVaultSearch(values, query, modes) });
  } catch (error) {
    self.postMessage({ error: error instanceof SyntaxError ? 'searchRegexInvalid' : 'searchFailed' });
  }
};

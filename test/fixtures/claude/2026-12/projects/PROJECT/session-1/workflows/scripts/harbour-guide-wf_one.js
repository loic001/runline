export const meta = {
  name: 'harbour-guide',
  phases: [{ title: 'Draft' }, { title: "Build", detail: 'x' }, { title: 'Release' }],
};
await agent('phases: [{ title: \'No\' }]');

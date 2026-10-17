type SearchParams = Record<string, string | string[] | undefined>;

export function signupPath(path: "/signup" | "/signup/employee", searchParams: SearchParams) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      query.append(key, item);
    }
  }
  return query.size ? `${path}?${query}` : path;
}

export async function api(path, method = "GET", body) {
  let res, data;
  try {
    res = await fetch("api/" + path, { method, headers: method === "GET" ? {} : { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    data = await res.json();
  } catch {
    throw Object.assign(new Error("The request desk cannot be reached right now."), { status: 0 });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || "Request failed."), { status: res.status });
  return data;
}

import { documentId, getDocsFromServer, limit, orderBy, query, startAfter, where,
  type Query, type QueryDocumentSnapshot, type QuerySnapshot } from 'firebase/firestore';

// No partial results on offline reads or a failed page.
export async function readStandardPages(source: Query) {
  const docs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page: QuerySnapshot = await getDocsFromServer(query(source,orderBy(documentId()),
      ...(cursor ? [startAfter(cursor)] : []),limit(300)));
    docs.push(...page.docs);
    if (page.size < 300) return {docs,size:docs.length,empty:!docs.length};
    cursor=page.docs.at(-1);
  }
}

export async function relatedRequests(source: Query, ids: string[]) {
  const docs: QueryDocumentSnapshot[] = [];
  for (let i=0;i<ids.length;i+=30) {
    const batch=ids.slice(i,i+30);
    const page=await readStandardPages(query(source,where('standardId','in',batch)));
    docs.push(...page.docs);
  }
  return {docs};
}

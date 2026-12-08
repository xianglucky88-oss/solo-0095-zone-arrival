export function createSession(product) {
    return { source: null, result: null, view: product.views[0].id, options: {}, message: '', audition: null };
}
export function replaceSource(product, state, source) {
    const result = product.load(source);
    // 试音批次是会话态：换素材即另起会话，旧批次不迁移。
    Object.assign(state, { source, result, options: {}, message: '素材已载入。', audition: result.audition ? result.audition.state : null });
}

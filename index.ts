import { Context, DocumentModel, ForbiddenError, PERM, PRIV, PrivilegeError, ProblemDoc, ProblemModel, ProblemNotFoundError } from 'hydrooj';

declare module 'hydrooj' {
    interface ProblemDoc {
        vote?: number;
    }
}

async function vote(domainId: string, _id: number, uid: number, value: number) {
    const doc = await DocumentModel.get(domainId, DocumentModel.TYPE_PROBLEM, _id);
    if (!doc) throw new ProblemNotFoundError(domainId, _id);
    // setStatus(domainId, docType, docId, uid, $set, $unset, returnDocument)
    // 'before' 是第 7 个参数，放错位会被当成 $unset 的值，Mongo 直接报 Modifiers 错误
    const before = await DocumentModel.setStatus(
        domainId, DocumentModel.TYPE_PROBLEM, _id, uid,
        { vote: value }, null, 'before',
    );
    let inc = value;
    if (before?.vote) inc -= before.vote;
    return inc
        ? await DocumentModel.inc(domainId, DocumentModel.TYPE_PROBLEM, _id, 'vote', inc)
        : doc;
}

export function apply(ctx: Context) {
    if (!ProblemModel.PROJECTION_PUBLIC.includes('vote' as any)) {
        ProblemModel.PROJECTION_PUBLIC.push('vote' as any);
    }
    if (!ProblemModel.PROJECTION_LIST.includes('vote' as any)) {
        ProblemModel.PROJECTION_LIST.push('vote' as any);
    }

    ctx.withHandlerClass('ProblemDetailHandler', (ProblemDetailHandler) => {
        // 用自定义 operation，不去覆盖核心的 postUpvote/postDownvote ——
        // 那两个是题解（solution）投票，抢过来会让题解点赞把题解 id 当题目 docId 用。
        ProblemDetailHandler.prototype.postVoteUp = async function postVoteUp() {
            const { domainId, psid } = this.args;
            if (!this.user.hasPriv(PRIV.PRIV_USER_PROFILE)) {
                throw new ForbiddenError("You're not logged in.");
            }
            const pdoc = await vote(domainId, +psid, this.user._id, 1);
            this.back({ vote: pdoc.vote, user_vote: 1 });
        }
        ProblemDetailHandler.prototype.postVoteDown = async function postVoteDown() {
            const { domainId, psid } = this.args;
            if (!this.user.hasPriv(PRIV.PRIV_USER_PROFILE)) {
                throw new ForbiddenError("You're not logged in.");
            }
            const pdoc = await vote(domainId, +psid, this.user._id, -1);
            this.back({ vote: pdoc.vote, user_vote: -1 });
        }
    });

    ctx.on('handler/before/ProblemDetail', async (h) => {
        h.UiContext.psdoc = h.response.body.psdoc;
    });
}

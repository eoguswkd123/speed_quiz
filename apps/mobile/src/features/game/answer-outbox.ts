/**
 * 내가 누른 답을 서버가 확인할 때까지 보관. 끊긴 동안 누른 답은 재접속 후 다시 보내고,
 * 보냈는데 확인(ack)이 없으면 죽은 연결로 보고 한 번 다시 연결함.
 */
import type { ClientData, ServerMessage } from '@speed-quiz/protocol';

import type { GameSocket } from '@/services/socket/game-socket';

type Answer = ClientData['answer'];

export const ACK_TIMEOUT_MS = 2_000;

export class AnswerOutbox {
  private pending: Answer | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** 답 하나에 강제 재연결은 한 번만 (느린 연결에서 계속 끊지 않게) */
  private forced = false;

  constructor(private readonly socket: Pick<GameSocket, 'send' | 'reconnect'>) {}

  submit(answer: Answer): void {
    this.clear();
    this.pending = answer;
    this.flush();
  }

  onMessage(msg: ServerMessage): void {
    const pending = this.pending;
    if (!pending) return;
    switch (msg.type) {
      case 'round.question':
        if (pending.roundId !== msg.data.roundId || msg.data.alreadyAnswered) this.clear();
        else this.flush();
        break;
      case 'answer.ack':
        if (pending.roundId === msg.data.roundId) this.clear();
        break;
      case 'round.result':
      case 'round.wait':
        this.clear();
        break;
    }
  }

  clear(): void {
    this.pending = null;
    this.forced = false;
    this.stopTimer();
  }

  private flush(): void {
    this.stopTimer();
    // 보내지 못하면(끊김) 보관해 두고, 재접속 후 round.question을 받을 때 다시 보냄
    if (!this.pending || !this.socket.send('answer', this.pending) || this.forced) return;
    this.timer = setTimeout(() => {
      this.forced = true;
      this.socket.reconnect();
    }, ACK_TIMEOUT_MS);
  }

  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

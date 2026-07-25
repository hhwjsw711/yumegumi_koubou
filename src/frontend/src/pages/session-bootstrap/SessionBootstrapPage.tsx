import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "../../components/common/EmptyState";
import { sessionRepository } from "../../repositories/appSessionRepository";

export function SessionBootstrapPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const session = await sessionRepository.createSession();
        if (cancelled) {
          return;
        }

        navigate(`/sessions/${session.sessionId}/workspace`, { replace: true });
      } catch (bootstrapError) {
        if (!cancelled) {
          setError(
            bootstrapError instanceof Error
              ? bootstrapError.message
              : "创建会话失败。",
          );
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  if (error) {
    return (
      <div className="loading-state">
        <EmptyState title="创建会话失败" description={error} />
      </div>
    );
  }

  return <div className="loading-state">正在创建会话...</div>;
}

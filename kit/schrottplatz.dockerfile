FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @opencode/cli@2.5.1 \
    && opencode --version | grep -Fx 'opencode v2.5.1'

RUN groupmod -n agent node && usermod -l agent -d /home/agent -m node \
    && mkdir -p /home/agent/workspace /home/agent/.docker/sandbox/locks \
    && touch /etc/sandbox-persistent.sh \
    && chown -R agent:agent /home/agent /etc/sandbox-persistent.sh
ENV HOME=/home/agent BASH_ENV=/etc/sandbox-persistent.sh \
    NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
COPY config/ /etc/opencode/
USER agent
WORKDIR /home/agent/workspace
ENTRYPOINT ["opencode"]
CMD []

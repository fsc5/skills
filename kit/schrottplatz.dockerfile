FROM docker.io/sbx/shell-docker-image:latest
USER agent
RUN test "$(id -u)" != 0 \
    && id -nG | grep -qw docker \
    && docker --version && gh --version \
    && npm install -g @opencode/cli@2.5.1 \
    && opencode --version | grep -Fx 'opencode v2.5.1'

COPY config/ /etc/opencode/
WORKDIR /home/agent/workspace
ENTRYPOINT ["opencode"]
CMD []

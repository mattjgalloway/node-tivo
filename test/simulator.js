'use strict';

const net = require('node:net');
const { once } = require('node:events');

// Loopback only. Standby is modelled as a connected, silent device.
async function simulate({ port = 0, channel = '101', standby = false, onConnect } = {}) {
    const sockets = new Set();
    const commands = [];
    const server = net.createServer(socket => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', () => socket.destroy());
        const status = () => socket.write('CH_STATUS ' + channel + ' REMOTE\r');
        if (onConnect) onConnect(socket);
        else if (!standby) status();

        let pending = '';
        socket.setEncoding('utf8');
        socket.on('data', data => {
            const frames = (pending + data).split('\r');
            pending = frames.pop();
            for (const command of frames) {
                commands.push(command);
                if (command === 'IRCODE STANDBY') {
                    standby = !standby;
                    if (!standby) status();
                } else if (!standby && command.startsWith('SETCH ')) {
                    if (/^SETCH [0-9]+$/.test(command)) {
                        channel = command.slice(6);
                        status();
                    } else {
                        socket.write('CH_FAILED INVALID_CHANNEL\r');
                    }
                }
            }
        });
    });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    return {
        config: { ip: '127.0.0.1', port: server.address().port },
        commands,
        close() {
            for (const socket of sockets) socket.destroy();
            return new Promise(resolve => server.close(resolve));
        }
    };
}

module.exports = simulate;
if (require.main === module) {
    simulate({ port: Number(process.argv[2] || 31339) }).then(({ config }) => {
        console.log('Simulated TiVo listening on ' + config.ip + ':' + config.port);
    });
}

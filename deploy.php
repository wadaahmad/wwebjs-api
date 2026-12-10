<?php

namespace Deployer;

require 'recipe/common.php';

// Project name
set('application', 'wwebjs-api');

// [Optional] Allocate tty for git clone. Default value is false.
set('git_tty', true);

// Shared files/dirs between deploys
set('shared_files', []);
set('shared_dirs', []);

// Writable dirs by web server
set('writable_dirs', []);

// Runtime refreshes workers inside the sibling wweb-admin stack.
set('wweb_admin_path', '/var/www/web/wweb_admin/');

// Hosts — build/push on bm2 only; runtime on bm3 only
host('edfalbm2')
    ->hostname('edfalbm2')
    ->configFile('~/.ssh/config')
    ->identityFile('~/.ssh/id_rsa')
    ->stage('live')
    ->set('deploy_path', '/var/www/web/wwebjs-api/')
    ->set('application_dir', '/var/www/web/wwebjs-api/')
    ->set('script_file', 'update-live.sh')
    ->set('registry_build', true)
    ->set('deploy_runtime', false);

host('edfalbm3')
    ->hostname('edfalbm3')
    ->configFile('~/.ssh/config')
    ->identityFile('~/.ssh/id_rsa')
    ->stage('live')
    ->set('deploy_path', '/var/www/web/wwebjs-api/')
    ->set('application_dir', '/var/www/web/wwebjs-api/')
    ->set('script_file', 'update-live.sh')
    ->set('registry_build', false)
    ->set('deploy_runtime', true);

// Tasks

task('script:permit', function () {
    run('sudo /usr/local/sbin/permit.sh {{application_dir}}', ['tty' => true]);
});

task('script:addexec', function () {
    run('chmod +x {{deploy_path}}{{script_file}}', ['tty' => true]);
});

desc('Remove tmp directory');
task('script:remove-tmp', function () {
    run('rm -rf /tmp');
});

desc('Build and push worker image to local registry (builder hosts only)');
task('registry:build', function () {
    if (!get('registry_build')) {
        writeln('Skip registry:build on ' . get('hostname'));
        return;
    }
    run('cd {{deploy_path}} && REGISTRY_BUILD=1 ./{{script_file}}', ['tty' => true]);
});

desc('Deploy workers via wweb-admin orchestrator (does not rebuild gateway)');
task('script:deploy', function () {
    if (!get('deploy_runtime')) {
        writeln('Skip script:deploy on builder-only host ' . get('hostname'));
        return;
    }
    run('cd {{deploy_path}} && REGISTRY_BUILD=0 ./{{script_file}}', ['tty' => true]);
});

desc('Docker compose ps (wweb-admin stack) + managed workers');
task('docker:ps', function () {
    run('cd {{wweb_admin_path}} && docker compose ps -a && docker ps --filter label=wweb.managed=1', ['tty' => true]);
});

desc('Docker compose logs (wweb-admin gateway)');
task('docker:logs', function () {
    run('cd {{wweb_admin_path}} && docker compose logs -f --tail=200 wweb-admin', ['tty' => true]);
});

desc('Deploy your project');
task('deploy', [
    'registry:build',
    'script:deploy',
]);

// [Optional] If deploy fails automatically unlock.
after('deploy:failed', 'deploy:unlock');
